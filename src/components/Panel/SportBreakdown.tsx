import { memo, useState } from 'react';
import { t } from '@/utils/const';
import { DIST_UNIT, colorFromType, labelForType } from '@/utils/utils';
import {
  TypeTotals,
  formatDistance,
  formatHours,
  mainSports,
} from '@/utils/stats';
import { BREAKDOWN_ROW } from './breakdownRow';

interface ISportBreakdownProps {
  types: TypeTotals[];
  selected: string | null;
  onSelect: (_type: string) => void;
  /** changes on a theme switch, so the memoised colours are picked again */
  themeKey: number;
}

const ROW = BREAKDOWN_ROW;

/**
 * One row per sport: how often, and how far (or how long, for sports without
 * a distance). Picking a row narrows the map and the list to that sport.
 */
const SportBreakdown = ({
  types,
  selected,
  onSelect,
}: ISportBreakdownProps) => {
  const [open, setOpen] = useState(false);
  if (types.length === 0) return null;
  const most = types[0].count;
  // A year's handful of odd sessions wait behind one row, so they don't
  // push the calendar and the list down the panel; the sport picked always
  // shows.
  const { main, rest } = mainSports(types);
  const folded =
    rest.length > 0 && !open && !rest.some(({ type }) => type === selected);
  const shown = folded ? main : types;

  return (
    <section className="px-3 pb-4">
      <h2 className="eyebrow px-2 pb-1.5">{t('运动', 'Sports')}</h2>
      <ul>
        {shown.map(({ type, count, distance, seconds }) => {
          const color = colorFromType(type);
          const active = selected === type;
          return (
            <li key={type}>
              <button
                type="button"
                aria-pressed={active}
                onClick={() => onSelect(type)}
                className={`${ROW} ${
                  active ? 'bg-brand-soft' : 'hover:bg-ink/5'
                } ${selected && !active ? 'opacity-50 hover:opacity-100' : ''}`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: color }}
                  />
                  <span className="truncate font-medium">
                    {labelForType(type, count)}
                  </span>
                </span>
                <span
                  aria-hidden="true"
                  className="h-1.5 overflow-hidden rounded-full bg-ink/8"
                >
                  <span
                    className="block h-full rounded-full"
                    style={{
                      width: `${Math.max(4, (count / most) * 100)}%`,
                      backgroundColor: color,
                    }}
                  />
                </span>
                <span className="tabular text-right text-muted">
                  {t(
                    `${count.toLocaleString()} 次`,
                    `${count.toLocaleString()}×`
                  )}
                </span>
                <span className="tabular text-right">
                  {distance > 0
                    ? `${formatDistance(distance)} ${DIST_UNIT}`
                    : formatHours(seconds)}
                </span>
              </button>
            </li>
          );
        })}
        {rest.length > 0 && (
          <li>
            <button
              type="button"
              aria-expanded={!folded}
              onClick={() => setOpen(folded)}
              className={`${ROW} text-muted hover:bg-ink/5 hover:text-ink`}
            >
              <span className="col-span-2 flex items-center gap-2">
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
                  ? t(`其余 ${rest.length} 项`, `${rest.length} more`)
                  : t('收起', 'Fewer')}
              </span>
              {folded && (
                <span className="tabular text-right">
                  {t(
                    `${rest.reduce((sum, { count }) => sum + count, 0)} 次`,
                    `${rest.reduce((sum, { count }) => sum + count, 0)}×`
                  )}
                </span>
              )}
            </button>
          </li>
        )}
      </ul>
    </section>
  );
};

export default memo(SportBreakdown);
