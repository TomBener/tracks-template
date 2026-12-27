import { memo, useState } from 'react';
import { cityName } from '@/utils/cityName';
import { t } from '@/utils/const';
import { DIST_UNIT } from '@/utils/utils';
import { formatDistance, mainShare, type PlaceTotals } from '@/utils/stats';

/**
 * Where the activities went, in every year or in the one picked: how many
 * countries, provinces (and US states) and places, and the places by
 * distance. Picking one shows its routes on the map. A place in China is its prefecture-level city or autonomous
 * prefecture (a municipality, 上海市, is one); abroad, the travel page's
 * place by its English name, a town or a sight as often as a city
 * (startCity.ts), so the count reads 地点, not 城市.
 * The countries are counted from two on: one country says nothing.
 * As with the sports, the cities with little of the distance wait behind
 * one button (mainShare); the city picked always shows.
 */
const Places = ({
  places: { countries, provinces, cities },
  city,
  onSelect,
}: {
  places: PlaceTotals;
  city: string | null;
  onSelect: (_city: string) => void;
}) => {
  const [open, setOpen] = useState(false);
  const ranked = Object.entries(cities).sort((a, b) => b[1] - a[1]);
  const { main, rest } = mainShare(ranked, ([, distance]) => distance);
  const folded =
    rest.length > 0 && !open && !rest.some(([name]) => name === city);
  const shown = folded ? main : ranked;
  const counts = [
    ...(countries.length > 1
      ? [{ label: t('国家', 'Countries'), value: countries.length }]
      : []),
    { label: t('省/州', 'Provinces/states'), value: provinces.length },
    { label: t('地点', 'Places'), value: ranked.length },
  ];

  return (
    <section className="px-5 pb-5">
      <h2 className="eyebrow pb-2">{t('足迹', 'Places')}</h2>
      <dl className="grid grid-cols-3 gap-3">
        {counts.map(({ label, value }) => (
          <div key={label}>
            <dt className="text-xs text-muted">{label}</dt>
            <dd className="text-2xl font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
      <ul className="mt-3 flex flex-wrap gap-1.5">
        {shown.map(([name, distance]) => (
          <li key={name}>
            <button
              type="button"
              aria-pressed={city === name}
              onClick={() => onSelect(name)}
              className={`rounded-full border px-2.5 py-1 text-xs transition-colors ${
                city === name
                  ? 'border-brand bg-brand-soft text-brand'
                  : 'border-line text-ink hover:border-brand hover:text-brand'
              }`}
            >
              {cityName(name)}
              <span className="tabular ml-1.5 text-muted">
                {formatDistance(distance)} {DIST_UNIT}
              </span>
            </button>
          </li>
        ))}
        {rest.length > 0 && (
          <li>
            <button
              type="button"
              aria-expanded={!folded}
              onClick={() => setOpen(folded)}
              className="flex items-center gap-1.5 rounded-full border border-line px-2.5 py-1 text-xs text-muted transition-colors hover:border-brand hover:text-brand"
            >
              <svg
                viewBox="0 0 12 12"
                aria-hidden="true"
                className={`h-2 w-2 shrink-0 fill-none stroke-current stroke-2 transition-transform [stroke-linecap:round] [stroke-linejoin:round] ${
                  folded ? '' : 'rotate-90'
                }`}
              >
                <path d="M4 2l4 4-4 4" />
              </svg>
              {folded
                ? t(`其余 ${rest.length} 个地点`, `${rest.length} more`)
                : t('收起', 'Fewer')}
              {folded && (
                <span className="tabular">
                  {formatDistance(rest.reduce((sum, [, d]) => sum + d, 0))}{' '}
                  {DIST_UNIT}
                </span>
              )}
            </button>
          </li>
        )}
      </ul>
    </section>
  );
};

export default memo(Places);
