import { memo } from 'react';
import CountUp from '@/components/CountUp';
import { Chip } from '@/components/Panel/Overview';
import { IS_CHINESE, t } from '@/utils/const';
import { countryName, earthText, modeName, nf } from '@/utils/travel/format';
import type { Totals } from '@/utils/travel/stats';
import type { Mode } from '@/utils/travel/types';

const whole = (v: number) => nf.format(Math.round(v));
const capitalize = (text: string) =>
  text.charAt(0).toUpperCase() + text.slice(1);

/**
 * The headline of the panel, as on the map page: how far the journeys
 * shown went, and the numbers that round it out, which run to their new
 * values when the year or the mode changes. The countries are counted and
 * named from two on: one country, as in a year spent at home, says nothing.
 */
const TravelOverview = ({
  totals,
  year,
  years,
  mode,
  onClearMode,
}: {
  totals: Totals;
  year: number | null;
  /** the years with a journey, newest first */
  years: number[];
  mode: Mode | null;
  onClearMode: () => void;
}) => {
  const scope =
    year === null
      ? years.length
        ? `${years[years.length - 1]} – ${years[0]}`
        : ''
      : t(`${year} 年`, String(year));
  const abroad = totals.countries.length > 1;
  const kpis = [
    { label: t('旅程', 'Journeys'), value: totals.journeys },
    { label: t('行程', 'Legs'), value: totals.legs },
    ...(abroad
      ? [{ label: t('国家', 'Countries'), value: totals.countries.length }]
      : []),
    { label: t('地点', 'Places'), value: totals.places },
  ];

  return (
    <section className="px-5 pt-6 pb-5">
      <div className="flex min-h-[1.375rem] flex-wrap items-center gap-2">
        <span className="eyebrow">{scope}</span>
        {mode && <Chip label={modeName(mode)} onClear={onClearMode} />}
      </div>
      <p className="mt-2 flex items-baseline gap-2">
        <span className="text-[4rem] leading-[0.92] font-bold tracking-[-0.03em] [font-stretch:112%]">
          <CountUp value={totals.km} format={whole} />
        </span>
        <span className="text-lg font-medium text-muted">km</span>
      </p>
      <p className="mt-2 text-xs text-muted">
        {/* how the distances are counted: the notes under the list */}
        {t(earthText(totals.km), capitalize(earthText(totals.km)))}
      </p>
      {/* as on the map page: a strip between two hairlines */}
      <dl className="mt-5 flex border-y border-line py-3.5">
        {kpis.map(({ label, value }) => (
          <div
            key={label}
            className="min-w-0 flex-1 border-l border-line px-3 first:border-l-0 first:pl-0 last:pr-0"
          >
            <dt className="truncate text-[0.6875rem] text-muted">{label}</dt>
            <dd className="mt-1 text-[0.9375rem] font-semibold whitespace-nowrap">
              <CountUp value={value} format={whole} />
            </dd>
          </div>
        ))}
      </dl>
      {abroad && (
        <p className="mt-3 text-xs leading-relaxed text-muted">
          {totals.countries.map(countryName).join(IS_CHINESE ? '、' : ', ')}
        </p>
      )}
    </section>
  );
};

export default memo(TravelOverview);
