import { memo, type ReactNode } from 'react';
import CountUp from '@/components/CountUp';
import { cityName } from '@/utils/cityName';
import { t } from '@/utils/const';
import { DIST_UNIT, ELEV_UNIT, labelForType } from '@/utils/utils';
import {
  Totals,
  formatDistance,
  formatElevation,
  formatHours,
} from '@/utils/stats';

interface IOverviewProps {
  totals: Totals;
  year: string;
  years: string[];
  type: string | null;
  city: string | null;
  onClearType: () => void;
  onClearCity: () => void;
}

// a filter in force, with its × to clear it (the travel page's too)
export const Chip = ({
  label,
  onClear,
}: {
  label: string;
  onClear: () => void;
}) => (
  <button
    type="button"
    onClick={onClear}
    className="inline-flex items-center gap-1.5 rounded-full border border-line bg-card py-0.5 pr-2 pl-2.5 text-xs font-medium text-ink transition-colors hover:border-brand hover:text-brand"
    aria-label={t(`取消筛选：${label}`, `Clear filter: ${label}`)}
  >
    {label}
    <span aria-hidden="true" className="text-muted">
      ×
    </span>
  </button>
);

const wholeNumber = (v: number) => Math.round(v).toLocaleString();
const climb = (metres: number) => `${formatElevation(metres)} ${ELEV_UNIT}`;
const days = (v: number) => t(`${Math.round(v)} 天`, `${Math.round(v)} d`);

/**
 * The headline of the panel: total distance for whatever is selected, and
 * the four numbers that round it out. They run to their new values when
 * the selection changes.
 */
const Overview = ({
  totals,
  year,
  years,
  type,
  city,
  onClearType,
  onClearCity,
}: IOverviewProps) => {
  const scope =
    year === 'Total'
      ? years.length
        ? `${years[years.length - 1]} – ${years[0]}`
        : ''
      : t(`${year} 年`, year);
  // sports without a distance (badminton, yoga ...) lead with their time,
  // which stays still: running through it would switch its unit
  const [hero, unit]: [ReactNode, string] =
    totals.distance > 0 || totals.seconds === 0
      ? [
          <CountUp key="d" value={totals.distance} format={formatDistance} />,
          DIST_UNIT,
        ]
      : (formatHours(totals.seconds).split(' ') as [string, string]);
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
      value: <CountUp value={totals.elevation} format={climb} />,
    },
    {
      label: t('最长连续', 'Best streak'),
      value: <CountUp value={totals.streak} format={days} />,
    },
  ];

  return (
    <section className="px-5 pt-6 pb-5">
      <div className="flex min-h-[1.375rem] flex-wrap items-center gap-2">
        <span className="eyebrow">{scope}</span>
        {type && <Chip label={labelForType(type, 2)} onClear={onClearType} />}
        {city && <Chip label={cityName(city)} onClear={onClearCity} />}
      </div>
      <p className="mt-2 flex items-baseline gap-2">
        <span className="text-[4rem] leading-[0.92] font-bold tracking-[-0.03em] [font-stretch:112%]">
          {hero}
        </span>
        <span className="text-lg font-medium text-muted">{unit}</span>
      </p>
      {/* as on the summary page: a strip between two hairlines */}
      <dl className="mt-6 flex border-y border-line py-3.5">
        {kpis.map(({ label, value }) => (
          <div
            key={label}
            className="min-w-0 flex-1 border-l border-line px-3 first:border-l-0 first:pl-0 last:pr-0"
          >
            <dt className="truncate text-[0.6875rem] text-muted">{label}</dt>
            <dd className="mt-1 text-[0.9375rem] font-semibold whitespace-nowrap">
              {value}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
};

export default memo(Overview);
