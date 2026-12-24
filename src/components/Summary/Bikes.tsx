import { memo } from 'react';
import type { BikeTotals, bikeSpans } from '@/utils/bikes';
import { t } from '@/utils/const';
import { formatDistance, paceOrSpeedOf } from '@/utils/stats';
import { DIST_UNIT } from '@/utils/utils';

// when a bike was ridden: its first and last month, or since when for the
// bike still ridden
const when = (
  { key, current }: BikeTotals['bike'],
  span: [string, string] | undefined
) => {
  if (key === 'other') {
    return t('共享、借来或租来的车', 'Shared, borrowed or rented');
  }
  if (!span) return '';
  return current
    ? t(`${span[0]} 起`, `Since ${span[0]}`)
    : `${span[0]} – ${span[1]}`;
};

/**
 * Each bike's rides: its name and when it was ridden, the distance, how many
 * rides and the average moving speed. The bikes are inferred from the date
 * and place (src/utils/bikes.ts).
 */
const Bikes = ({
  bikes,
  spans,
}: {
  bikes: BikeTotals[];
  /** over every year, so a year shows when the bike was ridden at all */
  spans: ReturnType<typeof bikeSpans>;
}) => (
  <ul className="grid grid-cols-2 gap-x-5 gap-y-6 sm:flex">
    {bikes.map(({ bike, count, distance, seconds }) => {
      const speed = seconds ? paceOrSpeedOf('Ride', distance / seconds) : null;
      return (
        <li
          key={bike.key}
          className="flex min-w-0 flex-col border-line sm:flex-1 sm:border-l sm:pl-5 sm:first:border-l-0 sm:first:pl-0"
        >
          <p
            className={`text-sm font-medium text-balance ${bike.key === 'other' ? 'text-muted' : ''}`}
          >
            {bike.name}
          </p>
          <p className="tabular truncate text-xs text-muted">
            {when(bike, spans[bike.key])}
          </p>
          <p className="tabular mt-auto pt-3 text-2xl font-bold tracking-tight">
            {formatDistance(distance)}
            <span className="ml-1 text-sm font-medium text-muted">
              {DIST_UNIT}
            </span>
          </p>
          <p className="tabular mt-1 text-xs text-muted">
            {t(`${count} 次`, `${count} ${count === 1 ? 'ride' : 'rides'}`)}
            {/* the other bikes are too mixed for one speed to mean much */}
            {speed && bike.key !== 'other' && ` · ${speed.value} ${speed.unit}`}
          </p>
        </li>
      );
    })}
  </ul>
);

export default memo(Bikes);
