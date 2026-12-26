import { memo } from 'react';
import CountUp from '@/components/CountUp';
import { t } from '@/utils/const';
import {
  FOG_UNTIL_EN,
  FOG_UNTIL_ZH,
  type FogData,
  WORLD_BITS,
} from '@/utils/fogOfWorld';
import { MODE_KEY, modeName } from '@/utils/travel/format';
import type { Mode } from '@/utils/travel/types';

const EARTH_CIRCUMFERENCE_M = 40075016.686;

const km2 = (v: number) => (v >= 10 ? v.toFixed(1) : v.toFixed(2));
const wholeNumber = (v: number) => Math.round(v).toLocaleString();

/**
 * The panel of the travel page's Fog of World tab: what the app's footprint
 * covers, the provinces it is in, and what the data is. In place of the
 * year's numbers, modes and journeys: the footprint has no time and no
 * journeys.
 */
const FogOverview = ({
  fog,
  legs,
  modes,
  onToggleLegs,
}: {
  fog: FogData;
  // the journeys it could meet drawn over it, to compare, and the modes
  // of their legs
  legs: boolean;
  modes: Mode[];
  onToggleLegs: () => void;
}) => {
  // the side of the app's pixel where the footprint is
  const [[, south], [, north]] = fog.bounds;
  const pixelMetres =
    (EARTH_CIRCUMFERENCE_M / 2 ** WORLD_BITS) *
    Math.cos((((south + north) / 2) * Math.PI) / 180);
  const kpis = [
    {
      label: t('点亮格子', 'Pixels lit'),
      value: <CountUp value={fog.pixels} format={wholeNumber} />,
    },
    {
      label: t('每格', 'A pixel'),
      value: `≈ ${Math.round(pixelMetres)} m`,
    },
    {
      label: t('省份', 'Provinces'),
      value: fog.provinces.length,
    },
  ];

  return (
    <>
      <section className="px-5 pt-6 pb-5">
        <span className="eyebrow">
          {t(
            `世界迷雾 · 截至 ${FOG_UNTIL_ZH}前后`,
            `Fog of World · to about ${FOG_UNTIL_EN}`
          )}
        </span>
        <p className="mt-2 flex items-baseline gap-2">
          <span className="text-[4rem] leading-[0.92] font-bold tracking-[-0.03em] [font-stretch:112%]">
            <CountUp value={fog.area} format={km2} />
          </span>
          <span className="text-lg font-medium text-muted">km²</span>
        </p>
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
        <div className="mt-4 flex items-center gap-3">
          <button
            type="button"
            aria-pressed={legs}
            onClick={onToggleLegs}
            className={`shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
              legs
                ? 'border-brand bg-brand-soft text-brand'
                : 'border-line text-ink hover:border-brand hover:text-brand'
            }`}
          >
            {t('叠加旅程', 'Show the journeys too')}
          </button>
          {legs && (
            // what each colour on the map is: the footprint, and the
            // journeys over it in their modes' colours, as on the map
            // with the journeys
            <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
              {[
                { key: 'fog', label: t('足迹', 'Footprint'), color: 'fog' },
                ...modes.map((m) => ({
                  key: m,
                  label: modeName(m),
                  color: `mode-${MODE_KEY[m]}`,
                })),
              ].map(({ key, label, color }) => (
                <span key={key} className="inline-flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className="h-0.5 w-3.5 rounded-full"
                    style={{ background: `var(--color-${color})` }}
                  />
                  {label}
                </span>
              ))}
            </span>
          )}
        </div>
        {legs && (
          <p className="mt-2 text-xs text-muted">
            {t(
              `叠加截至 ${FOG_UNTIL_ZH}前后、起止都在足迹所经省份的旅程。`,
              `Journeys to about ${FOG_UNTIL_EN} that start and end in the provinces the footprint covers.`
            )}
          </p>
        )}
      </section>
      <section className="px-5 pb-5">
        <h2 className="eyebrow pb-2">{t('省份', 'Provinces')}</h2>
        <ul className="flex flex-wrap gap-1.5">
          {fog.provinces.map(([name, area]) => (
            <li
              key={name}
              className="rounded-full border border-line px-2.5 py-1 text-xs text-ink"
            >
              {name}
              <span className="tabular ml-1.5 text-muted">{km2(area)} km²</span>
            </li>
          ))}
        </ul>
      </section>
      <section className="px-5 pb-6">
        <p className="text-xs leading-relaxed text-muted">
          {t(
            '世界迷雾 App 在手机上记下的足迹：手机到过的地方都点亮。它不记时间，也不分旅程，所以不计入其他年份和统计页的任何数字。',
            'The footprint the Fog of World app kept on the phone: every place the phone went is lit. It keeps no time and no journeys, so it counts in none of the numbers of the years or the summary page.'
          )}
        </p>
      </section>
    </>
  );
};

export default memo(FogOverview);
