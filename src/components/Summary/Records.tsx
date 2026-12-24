import { memo, useMemo } from 'react';
import { Link, useLocation } from 'react-router';
import { t } from '@/utils/const';
import {
  Activity,
  DIST_UNIT,
  ELEV_UNIT,
  M_TO_DIST,
  activityPath,
  convertMovingTime2Sec,
  isIndoorActivity,
  labelForType,
  titleForActivity,
} from '@/utils/utils';
import {
  formatClock,
  formatDistance,
  formatElevation,
  totalsByType,
} from '@/utils/stats';
import openOnMap from './openOnMap';

interface IRecord {
  label: string;
  value: string;
  unit: string;
  activity: Activity;
}

const best = (activities: Activity[], score: (_activity: Activity) => number) =>
  activities.reduce<Activity | null>(
    (top, activity) =>
      top === null || score(activity) > score(top) ? activity : top,
    null
  );

const date = (activity: Activity) => activity.start_date_local.slice(0, 10);

const DAY = 24 * 3600;

// A recording that can't be right stays out of the records: over a day of
// moving, or a distance covered at under 1 km/h on average (a watch left
// running for days after a walk).
const plausible = (activity: Activity) => {
  const seconds = convertMovingTime2Sec(activity.moving_time);
  if (seconds > DAY) return false;
  return (
    !(activity.distance > 0 && seconds > 0) ||
    (activity.distance / seconds) * 3.6 >= 1
  );
};

/**
 * The longest outing of the main sports, the biggest climb, the longest
 * session and the fastest ride, one to a row; each opens on the map.
 */
const Records = ({ activities: all }: { activities: Activity[] }) => {
  const { search } = useLocation();
  const records = useMemo(() => {
    const activities = all.filter(plausible);
    const list: IRecord[] = [];
    const sports = totalsByType(activities)
      .filter((s) => s.distance > 0)
      .sort((a, b) => b.distance - a.distance)
      .slice(0, 2);
    sports.forEach(({ type }) => {
      const activity = best(
        activities.filter((r) => r.type === type),
        (r) => r.distance
      );
      if (activity) {
        list.push({
          label: t(
            `最远${labelForType(type)}`,
            `Longest ${labelForType(type)}`
          ),
          value: formatDistance(activity.distance),
          unit: DIST_UNIT,
          activity,
        });
      }
    });
    const climb = best(
      activities.filter((r) => !isIndoorActivity(r)),
      (r) => r.elevation_gain ?? 0
    );
    if (climb?.elevation_gain) {
      list.push({
        label: t('最大爬升', 'Biggest climb'),
        value: formatElevation(climb.elevation_gain),
        unit: ELEV_UNIT,
        activity: climb,
      });
    }
    const longest = best(activities, (r) =>
      convertMovingTime2Sec(r.moving_time)
    );
    if (longest) {
      list.push({
        label: t('最长时间', 'Longest session'),
        value: formatClock(convertMovingTime2Sec(longest.moving_time)),
        unit: '',
        activity: longest,
      });
    }
    // rides of at least 10 km, so a short spin down a hill doesn't count
    const fastest = best(
      activities.filter((r) => r.type === 'Ride' && r.distance >= 10000),
      (r) => r.average_speed
    );
    if (fastest) {
      list.push({
        label: t('最快骑行', 'Fastest ride'),
        value: ((fastest.average_speed * 3600) / M_TO_DIST).toFixed(1),
        unit: `${DIST_UNIT}/h`,
        activity: fastest,
      });
    }
    return list;
  }, [all]);

  if (!records.length) return null;

  return (
    <ul className="-my-3 divide-y divide-line">
      {records.map(({ label, value, unit, activity }) => (
        <li key={label}>
          <Link
            to={{ pathname: activityPath(activity.activity_id), search }}
            onClick={openOnMap}
            className="group flex items-center gap-4 py-3"
          >
            <span className="min-w-0 flex-1">
              <span className="block text-xs text-muted">{label}</span>
              <span className="mt-1 block truncate text-sm font-medium transition-colors group-hover:text-brand">
                {titleForActivity(activity)}
              </span>
              <span className="tabular block text-xs text-muted">
                {date(activity)}
              </span>
            </span>
            <span className="tabular shrink-0 text-right text-2xl font-bold tracking-tight">
              {value}
              {unit && (
                <span className="ml-1 text-sm font-medium text-muted">
                  {unit}
                </span>
              )}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
};

export default memo(Records);
