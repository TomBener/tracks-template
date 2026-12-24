import { useMemo, useState } from 'react';
import useActivities from '@/hooks/useActivities';
import { useRoutesVersion } from '@/hooks/useRoutes';
import { t } from '@/utils/const';
import { routeMatches } from '@/utils/sameRoute';
import { formatClock, formatWhen, paceOrSpeed } from '@/utils/stats';
import {
  Activity,
  activityUrl,
  convertMovingTime2Sec,
  goToActivity,
} from '@/utils/utils';

// rows shown until "show all" is pressed
const SHOWN = 6;

// 14.9 km/h, but 17'44"/km
const paceText = (activity: Activity) => {
  const pace = paceOrSpeed(activity);
  if (!pace) return '';
  return `${pace.value}${pace.unit.startsWith('/') ? '' : ' '}${pace.unit}`;
};

/**
 * Every time the open activity's route was done, in every year and either
 * way round: its date, moving time and pace (or speed). The times it went the
 * other way are marked, and the fastest is picked among the times it went
 * the open activity's way: the other way round the climbs become descents.
 * A row opens that activity.
 */
const SameRoute = ({ activity }: { activity: Activity }) => {
  const { activities } = useActivities();
  // other years' routes may still be arriving
  const routesVersion = useRoutesVersion();
  const onSameRoute = useMemo(
    () => routeMatches(activity, activities),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activity, activities, routesVersion]
  );
  const [all, setAll] = useState(false);
  if (onSameRoute.length < 2) return null;

  // the open one is always among them
  const sameWay = onSameRoute.filter((m) => !m.reversed).map((m) => m.activity);
  const fastest =
    sameWay.length > 1
      ? sameWay.reduce((best, r) =>
          r.average_speed > best.average_speed ? r : best
        )
      : null;
  // the open one stays in the list when it is cut short
  const shown = all
    ? onSameRoute
    : onSameRoute.filter(
        (m, i) => i < SHOWN || m.activity.activity_id === activity.activity_id
      );
  const row =
    'tabular grid grid-cols-[1fr_auto_auto] items-center gap-x-3 px-2.5 py-1.5 text-xs';

  return (
    <section className="mt-4">
      <h3 className="mb-1.5 text-xs text-muted">
        {t(
          `同一路线 · ${onSameRoute.length} 次`,
          `Same route · ${onSameRoute.length} times`
        )}
      </h3>
      <ol className="overflow-hidden rounded-lg border border-line">
        {shown.map(({ activity: r, reversed }) => {
          const cells = (
            <>
              <span className="flex min-w-0 items-center gap-1.5">
                <span className="truncate">{formatWhen(r, true)}</span>
                {reversed && (
                  <span className="shrink-0 rounded border border-line px-1 text-[0.625rem] text-muted">
                    {t('反向', 'Reversed')}
                  </span>
                )}
                {r === fastest && (
                  <span className="shrink-0 rounded bg-brand-soft px-1 text-[0.625rem] font-semibold text-brand">
                    {t('最快', 'Fastest')}
                  </span>
                )}
              </span>
              <span>{formatClock(convertMovingTime2Sec(r.moving_time))}</span>
              <span className="min-w-[4.5rem] text-right">{paceText(r)}</span>
            </>
          );
          return (
            <li key={r.activity_id} className="border-line not-first:border-t">
              {r.activity_id === activity.activity_id ? (
                <div
                  aria-current="true"
                  className={`${row} bg-card-2 font-semibold text-ink`}
                >
                  {cells}
                </div>
              ) : (
                // the map page opens it from the address, and the page
                // scrolls to its row, as for one opened on the map; a
                // click with a modifier key opens it in a new tab
                <a
                  href={activityUrl(r.activity_id)}
                  onClick={(event) => {
                    if (
                      event.button !== 0 ||
                      event.metaKey ||
                      event.ctrlKey ||
                      event.shiftKey ||
                      event.altKey
                    ) {
                      return;
                    }
                    event.preventDefault();
                    goToActivity(r.activity_id);
                  }}
                  className={`${row} text-muted transition-colors hover:bg-card-2/60 hover:text-ink`}
                >
                  {cells}
                </a>
              )}
            </li>
          );
        })}
      </ol>
      {onSameRoute.length > shown.length && (
        <button
          type="button"
          onClick={() => setAll(true)}
          className="mt-1.5 text-xs font-medium text-brand hover:text-brand-strong"
        >
          {t(
            `显示全部 ${onSameRoute.length} 次`,
            `Show all ${onSameRoute.length}`
          )}
        </button>
      )}
    </section>
  );
};

export default SameRoute;
