import { memo } from 'react';
import { t } from '@/utils/const';
import {
  DIST_UNIT,
  ELEV_UNIT,
  colorFromType,
  labelForType,
} from '@/utils/utils';
import {
  TypeTotals,
  formatDistance,
  formatElevation,
  formatHours,
} from '@/utils/stats';

// the bar names this many sports; the rest are one "other"
const NAMED_SHARES = 3;

/**
 * How the moving time splits between the sports: one bar, a stretch for
 * each sport in its colour, longest first, over what share the largest
 * took. Nothing for a single sport.
 */
const TimeShare = ({ types }: { types: TypeTotals[] }) => {
  const timed = types
    .filter(({ seconds }) => seconds > 0)
    .sort((a, b) => b.seconds - a.seconds);
  const total = timed.reduce((sum, { seconds }) => sum + seconds, 0);
  if (timed.length < 2) return null;
  const share = (seconds: number) => Math.round((seconds / total) * 100);
  const named = timed.slice(0, NAMED_SHARES);
  // what the named shares leave of 100, so the shares add up; a stretch of
  // the bar that rounds to nothing still gets a name
  const other =
    100 - named.reduce((sum, { seconds }) => sum + share(seconds), 0);
  const otherText = other > 0 ? `${other}%` : '<1%';
  const shares = [
    ...named.map(
      ({ type, seconds }) => `${labelForType(type)} ${share(seconds)}%`
    ),
    ...(timed.length > NAMED_SHARES
      ? [t(`其他 ${otherText}`, `Other ${otherText}`)]
      : []),
  ];
  return (
    <div className="mb-5">
      <div
        role="img"
        aria-label={`${t('时长占比', 'Share of moving time')}: ${shares.join(', ')}`}
        className="flex h-2.5 gap-[2px] overflow-hidden rounded-full"
      >
        {timed.map(({ type, seconds }) => (
          <span
            key={type}
            className="min-w-[3px] basis-0"
            style={{
              flexGrow: seconds,
              backgroundColor: colorFromType(type),
            }}
          />
        ))}
      </div>
      <p className="tabular mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        <span>{t('时长占比', 'Share of moving time')}</span>
        {shares.map((text) => (
          <span key={text}>{text}</span>
        ))}
      </p>
    </div>
  );
};

/**
 * Every sport with its count, distance, time and climb, under how the
 * time splits between them.
 */
const SportTable = ({
  types,
}: {
  types: TypeTotals[];
  /** changes on a theme switch, so the sport colours are picked again */
  themeKey: number;
}) => (
  <>
    <TimeShare types={types} />
    <div className="-mx-1 overflow-x-auto">
      <table className="tabular w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-muted">
            <th className="px-1 pb-2 font-medium">{t('运动', 'Sport')}</th>
            <th className="px-1 pb-2 text-right font-medium">
              {t('次数', 'Count')}
            </th>
            <th className="px-1 pb-2 text-right font-medium">
              {t('距离', 'Distance')}
            </th>
            <th className="px-1 pb-2 text-right font-medium">
              {t('时长', 'Time')}
            </th>
            <th className="px-1 pb-2 text-right font-medium">
              {t('爬升', 'Climb')}
            </th>
          </tr>
        </thead>
        <tbody>
          {types.map(({ type, count, distance, seconds, elevation }) => (
            <tr key={type} className="border-t border-line">
              <td className="px-1 py-2">
                <span className="flex items-center gap-2 font-medium">
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: colorFromType(type) }}
                  />
                  {labelForType(type, count)}
                </span>
              </td>
              <td className="px-1 py-2 text-right">{count.toLocaleString()}</td>
              <td className="px-1 py-2 text-right">
                {distance > 0
                  ? `${formatDistance(distance)} ${DIST_UNIT}`
                  : '–'}
              </td>
              <td className="px-1 py-2 text-right">{formatHours(seconds)}</td>
              <td className="px-1 py-2 text-right">
                {elevation >= 1
                  ? `${formatElevation(elevation)} ${ELEV_UNIT}`
                  : '–'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  </>
);

export default memo(SportTable);
