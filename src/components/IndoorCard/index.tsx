import {
  Activity,
  colorFromType,
  convertMovingTime2Sec,
  emojiForType,
  labelForType,
  placeLine,
  DIST_UNIT,
} from '@/utils/utils';
import { t } from '@/utils/const';
import {
  formatClock,
  formatDistance,
  formatWhen,
  paceOrSpeed,
} from '@/utils/stats';

/**
 * Covers the map when the selected activity has no GPS route (badminton,
 * table tennis, a treadmill run, ...): the sport's emoji, the activity's
 * name, and the few numbers that describe an indoor session, in a strip
 * like the panel's. On a wide screen it is centred in the part of the map
 * the panel leaves (--map-left). Smaller on a phone, where the map is
 * pinned above the list at under half the screen.
 */
const IndoorCard = ({ activity }: { activity: Activity }) => {
  const color = colorFromType(activity.type);
  const stats: { label: string; value: string; unit: string }[] = [
    {
      label: t('时长', 'Moving time'),
      value: formatClock(convertMovingTime2Sec(activity.moving_time)),
      unit: '',
    },
  ];
  if (activity.distance > 0) {
    stats.push({
      label: t('距离', 'Distance'),
      value: formatDistance(activity.distance),
      unit: DIST_UNIT,
    });
  }
  const pace = paceOrSpeed(activity);
  if (pace) stats.push(pace);
  if (activity.average_heartrate) {
    stats.push({
      label: t('平均心率', 'Avg heart rate'),
      value: activity.average_heartrate.toFixed(0),
      unit: 'bpm',
    });
  }
  const place = placeLine(activity);

  return (
    <div className="absolute inset-0 z-10 flex items-center justify-center overflow-hidden bg-page px-6 py-4 lg:pl-[calc(var(--map-left,0px)+1.5rem)]">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.09]"
        style={{
          background: `radial-gradient(circle at calc(50% + var(--map-left, 0px) / 2) 42%, ${color} 0%, transparent 62%)`,
        }}
      />
      <div className="relative w-full max-w-md text-center">
        <div
          aria-hidden="true"
          className="text-4xl leading-none select-none lg:text-7xl"
        >
          {emojiForType(activity.type)}
        </div>
        <p className="eyebrow mt-3 lg:mt-5">
          {t('室内', 'Indoor')} · {labelForType(activity.type)}
        </p>
        <h2 className="mt-1 text-xl font-bold tracking-tight text-ink lg:mt-2 lg:text-3xl">
          {activity.name}
        </h2>
        <p className="tabular mt-1 text-sm text-muted">
          {formatWhen(activity, true)}
          {place ? ` · ${place}` : ''}
        </p>
        <dl className="mt-4 flex border-y border-line py-3 lg:mt-8 lg:py-4">
          {stats.map(({ label, value, unit }) => (
            <div
              key={label}
              className="min-w-0 flex-1 border-l border-line px-3 first:border-l-0"
            >
              <dt className="truncate text-xs text-muted">{label}</dt>
              <dd className="tabular mt-1 text-xl font-semibold tracking-tight whitespace-nowrap text-ink lg:text-2xl">
                {value}
                {unit && (
                  <span className="ml-1 text-xs font-medium text-muted">
                    {unit}
                  </span>
                )}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
};

export default IndoorCard;
